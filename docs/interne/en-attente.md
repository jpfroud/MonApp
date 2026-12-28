# Décisions et essais en attente

Extrait du parcours d’essai le 26 décembre 2026. « Vous » désigne le propriétaire du projet. Rien ici n’est accepté à sa place.

## À décider par vous

Rien n’a été accepté ni activé à votre place. Les quelque 600 petits choix faits en route sont dans le [registre des décisions](decisions.md#décisions-prises-en-autonomie-dans-les-lots) ; ne figurent ici que ceux qui changent votre usage ou votre risque. « Conseil » est l’avis de l’agent, pas une décision.

### Options livrées éteintes

| Option | Ce qu’elle apporte | À savoir | Conseil |
|---|---|---|---|
| Liens pour visiteurs, en lecture et en modification | Le parcours 6 | Éteints dans l’image seule, permis par défaut dans le modèle OpenShift, à votre demande du 24 décembre. Rien ne s’ouvre avant la création d’un lien. Un lien se transmet. | Garder pour la recette |
| Administration à plusieurs | Plusieurs administrateurs, invités, désactivation d’un membre, cession de l’espace, espaces que l’on rejoint, choix des avis, fichiers fermés aux invités | Une fois installée, elle ne s’enlève pas. [Détail](../operations/administration-avancee.md) | Après la recette |
| Administration générale | Une page pour toute l’installation : règle des liens visiteurs, espaces, comptes, journal | Les personnes désignées voient le nom et l’adresse de tous les comptes, mais aucun tableau. Une fois installée, elle ne s’enlève pas. [Détail](../operations/administration-generale.md) | Après la recette sur OpenShift ; déjà installée sous Windows par les deux scripts |
| Lien ouvert à « toute personne ayant un compte » | Partager hors de l’espace sans inviter chacun | Si l’inscription est libre, cela veut dire tout le monde. | Laisser éteint |
| Inscription par mot de passe | Allumée d’origine ; on peut la fermer | À fermer quand la connexion d’entreprise fonctionne. | Fermer à ce moment-là |
| Vider un post-it avec ses réactions | Aujourd’hui, « Vider le contenu » garde les réactions. Cette option les retire aussi, et `Ctrl+Z` les rend. | Change la base. [Fiche](../../specs/001-tableau-collaboratif/sticky-clear.md) | Attendre |
| Style des branches d’une carte mentale | Couleur, trait et épaisseur par branche | Change la base. | Attendre |
| Visiteurs : étiquettes, bordure et forme d’un post-it | Plus de réglages pour un visiteur | Change l’historique des visiteurs. | Attendre |
| Appels, partage d’écran, enregistrement, transcription | Se parler depuis le tableau | Demande un serveur d’appel à part, jamais essayé en réel. | Attendre |
| Tableau montré dans un autre site, notes créées par un programme, activités pour un grand public | Usages particuliers | Chacune ouvre une entrée de plus. | Seulement au besoin |

### Services extérieurs

Aucun n’est branché. Chacun demande un fournisseur, souvent un coût, et votre accord sur ce qui lui est envoyé.

- **Recherche d’images et de GIF sur le web.** Aujourd’hui, on dépose ou on colle les siens.
- **IA** : livrée, absente tant qu’aucun serveur n’est branché. Idées, résumés, cartes, compte rendu. Le texte choisi, ou celui de tout le tableau, part vers le serveur que vous réglez. [Brancher une IA](../operations/ia-installation.md), ou [l’essayer sur un PC](../operations/installation.md#avec-une-ia-compatible-openai).
- **Courriels** : invitations et rappels. Aujourd’hui, on envoie soi-même le lien.
- **Aperçu des liens et des documents Word, Excel, PowerPoint.** Le serveur devrait lire des sites extérieurs ou installer un convertisseur.
- **Intégrations** (messageries, suivi de tâches, fichiers en ligne) : mises de côté, comme vous l’avez demandé.

### Limites choisies

- **Un espace** : 200 membres, 200 tableaux actifs, 20 salons, et 40 tableaux hors salon par membre. Est-ce assez pour votre plus grande équipe ?
- **Invités et administrateurs**, si l’option est allumée : un invité ne crée pas de tableau et n’ouvre que les salons où on le met ; 20 administrateurs au plus.
- **Durée d’un lien visiteur** : un mois par défaut, un an au plus. Dans une organisation, 7 jours au plus tant que son propriétaire n’a pas changé ce réglage. Il n’existe pas de lien sans fin.
- **Visite déjà ouverte** : elle dure 7 jours sans redemander la phrase secrète.
- **Fichiers** : 8 Mo chacun, 50 fichiers et 40 Mo par tableau. Mural accepte 45 Mo par fichier.
- **Versions automatiques** : 90 au plus, gardées 90 jours, et 20 versions nommées.
- **Taille visée** : 5 000 comptes, à confirmer. Pour 45 000, il faut une autre base de données et plusieurs serveurs, travail prévu après cette recette.

### Choix qui diffèrent de Mural

- En mode privé, on ne voit pas les curseurs des autres.
- Un vote montre des totaux, jamais des noms, même à un ou deux votants : c’est votre choix du 22 décembre.
- Seul le propriétaire d’un tableau ouvre ses versions et le duplique. Mural le permet à ceux qui modifient.
- Le membre qui crée un tableau d’équipe lit les autres adresses en partie : `l…@exemple.fr`. Seules les personnes qui administrent l’espace les lisent en entier.
- Un tableau s’archive ; rien ne le supprime pour de bon, et un compte ne se supprime pas non plus.
- Pas de sous-dossiers dans un salon.

### Règles à trancher

1. **Une personne exclue d’un espace en entrée libre** peut revenir avec un autre compte si l’inscription est ouverte. Rester « sur demande », ou fermer l’inscription par mot de passe, règle presque tout.
2. **Un membre changé en invité** garde les tableaux déjà ouverts par l’accès général. Faut-il les lui retirer ?
3. **Une adresse jamais vérifiée** suffit à recevoir des tableaux lors d’un import de Mural. À régler avant un vrai import.
4. **Une étape masquée du plan** arrive quand même dans le navigateur de qui peut modifier, visiteur compris. Est-ce acceptable ?
5. **Un partage d’écran mal terminé** arrête l’appel pour tous, par prudence.
6. **Une personne réactivée par l’annuaire** retrouve aussi son rôle d’administrateur.
7. **Une copie en bibliothèque ou en modèle personnel** survit au retrait de l’accès à l’original.
8. **Administration générale : qui voit les adresses ?** Les personnes désignées lisent l’adresse de tous les comptes. Est-ce acceptable ?
9. **Administration générale : prendre un espace.** Une personne désignée peut suspendre un propriétaire, puis confier son espace à un complice. Le journal le montre, rien ne l’empêche.
10. **Administration générale : sept jours** entre la suspension d’un propriétaire et le moment où son espace peut être confié. Est-ce le bon délai ?
11. **Export PowerPoint modifiable : les étapes masquées y figurent.** Seul un membre qui a le droit d’exporter peut le faire, et il reçoit déjà ce contenu avec le tableau. Le PDF et le PowerPoint en image des zones les montrent aussi, comme l’export du tableau entier. Faut-il les retirer de tous ces exports quand la personne ne peut pas révéler l’étape ?
12. **Post-it au verrou réservé aux animateurs : réagir reste possible** à tous ceux qui modifient. Est-ce voulu ?
13. **Objet verrouillé supprimé par un animateur** : un membre qui modifie peut le récupérer pendant 30 minutes ; il revient verrouillé. Est-ce voulu ?
14. **Cadre qui touche des objets libres et des objets verrouillés** : il laisse les verrouillés, pour ne pas emporter un décor. `Ctrl+Maj` prend tout. Votre vidéo de Mural ne montre qu’un cadre sur des objets tous verrouillés. Cela vous convient-il ?

### Risques à accepter

Ces risques restent après les protections. La dernière colonne vous appartient : elle est vide exprès. Le détail est dans le [modèle de menaces](../security/threat-model.md).

| Sujet | Ce qui peut encore arriver | Référence | Votre décision, nom et date |
|---|---|---|---|
| Faille connue d’une bibliothèque de l’image, sans correctif Debian | Jugée mineure par Debian et sans langue pour l’activer. Vous l’avez acceptée par écrit le 23 décembre 2026 pour les préversions de recette, jusqu’au 21 janvier 2027. Toute autre faille haute, ou une mise en production, demande un nouvel accord. | [EXC-02](../security/controls.md) | Accord écrit du 23 décembre 2026, texte dans EXC-02 |
| Visiteurs | Un lien transmis donne l’accès. Dans un espace à connexion obligatoire, quatre risques propres. | TM-060, TM-072 | |
| Administrateurs et invités | Un administrateur malveillant peut inviter un second compte à lui ; le journal le montre. Un invité peut recopier ce qu’il lit. | TM-065, TM-070 | |
| Espaces à rejoindre | Retour sous un autre compte, places ou demandes remplies par des comptes en série. | TM-076 | |
| Contenus gardés | Tableaux copiés, étapes masquées, passages surlignés et modèles laissent des traces dans la base et les sauvegardes. | TM-058, TM-059, TM-075, TM-078 | |
| Import de Mural | Adresse non vérifiée. | TM-066 | |
| Service partagé | Un fichier ou un tableau très lourd peut encore ralentir les autres ; certains cas n’ont pas été mesurés. | TM-071, TM-074 | |
| Page d’une personne | Les tableaux communs se voient d’un coup. | TM-077 | |

## Pas essayé

Tout a été joué par des robots dans Chromium, Firefox et WebKit, sur une machine d’essai. Personne n’a encore vérifié :

- un vrai **OpenShift** : installation, sauvegarde et retour arrière. À un seul pod, une mise à jour coupe le service jusqu’à une demi-minute. La **mise à jour sans interruption** demande plusieurs pods : mesurée sur un Kubernetes d’essai, elle reste à vérifier sur votre cluster ([plusieurs pods](../operations/plusieurs-pods.md)) ;
- un vrai **téléphone**, une tablette ou un stylet ;
- le vrai **Safari** et un clavier de Mac ;
- un **lecteur d’écran** : seules des vérifications automatiques ont été faites ;
- **120 vraies personnes** ensemble sur un tableau : des robots ont tenu cette séance une heure, sur une machine d’essai ; ni un usage de plusieurs jours ;
- des **milliers de vrais comptes** : une base inventée a été mesurée, pas la vôtre ;
- le vrai **Mural** : la comparaison vient de sa documentation, et l’import n’a jamais lu un vrai export ;
- votre **connexion d’entreprise** et votre annuaire ;
- un collage venu du vrai Word, d’Excel ou de Google Docs.

Ce parcours a été joué une fois par un robot, dans Chromium, avec deux comptes et un visiteur. Les pas marqués **Nouveau** ne l’ont pas été ainsi, pas plus que les pas 1.6, 2.2, 2.7 à 2.11 et 6.3, le dépôt de fichiers (1.4), l’entrée de Lou dans l’espace (7.2) et la fin de l’archivage (7.4) ; des essais automatiques séparés les couvrent.
