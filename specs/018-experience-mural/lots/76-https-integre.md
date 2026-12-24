# Lot 76 · Canevif sert le HTTPS lui-même

**But.** Retirer Caddy de l’installation Windows avant la huitième préversion : une faille connue de son image, joignable sans compte, occupait un cœur plus de dix secondes. Demande de la session de pilotage, le 24 décembre 2026. Tâche T91.

## Attendu

1. Éteint par défaut. Rien ne change pour OpenShift, Kubernetes ni derrière un proxy.
2. Certificat fabriqué au premier démarrage, gardé dans le volume, repris au redémarrage, renouvelé avant sa fin. Clé lisible du seul compte de Canevif, jamais dans un journal. Un certificat fourni est accepté.
3. TLS 1.2 au moins ; WebSocket, contrôle de santé, limites et délais gardés.
4. `canevif.ps1` : même commande, même adresse, rien à télécharger. Il reprend l’installation du propriétaire avec Caddy, et `-Retour` y ramène.
5. Relecture de sécurité indépendante, corrections relues.

## Résultat

- `MONAPP_HTTPS=1` ouvre Canevif en HTTPS sur son port habituel. Sans ce réglage, rien n’est chargé ni écrit. Réglages et entretien : [runbook](../../../docs/operations/runbook.md#service-partagé-sur-docker-ou-openshift).
- `server/https.mjs` tient le certificat : fabriqué pour l’adresse publique, un an environ, renouvelé seul à 30 jours de sa fin, sans couper personne. Clé et certificat sont dans un seul fichier privé du volume. Un certificat fourni est relu quand il change.
- L’installation Windows n’a plus qu’un conteneur et ne télécharge rien. `-PreparerHttps` a disparu. Compose fait de même avec `compose.https.yaml`.
- Une installation faite avec Caddy est reprise à la même adresse, sans se reconnecter. L’ancien serveur et son volume restent pour `-Retour`.
- Une ouverture TLS inachevée est fermée après dix secondes, ou aussitôt à l’arrêt.

**Limites.** Windows réel, Windows PowerShell 5.1 et Docker Desktop n’ont pas été essayés. Le navigateur avertit que le certificat est inconnu, et de nouveau à chaque renouvellement. Une rafale de connexions venue du réseau peut ralentir Canevif : pas de plafond, car tout le réseau arrive sous une seule adresse. Après `-Retour` vers l’installation avec Caddy, la faille de celui-ci revient, ouverte à ce PC seulement ; le script le dit.

### Relecture de sécurité

Deux passages. Le premier : aucun point bloquant, trois importants, quatorze mineurs. Les trois importants, corrigés dans `canevif.ps1` :

1. Une mise à jour coupée entre deux renommages, puis un retour, séparait l’ancienne version de son Caddy.
2. L’annulation d’un retour, coupée à son tour, pouvait faire de même.
3. Un simple avertissement de Docker faisait croire que la base n’existait pas : la mise à jour continuait sans copie.

Le second a confirmé ces corrections et trouvé six mineurs, corrigés aussi, sauf un : l’accord du propriétaire sur le retour vers Caddy, que la session de pilotage porte.

## Contrôles joués

@CONTROLES@

## Décisions prises en autonomie

- **`@peculiar/x509` 3.1.0** : la cryptographie est celle de Node, le paquet ne compose que le certificat ; suivi, licence MIT, aucune faille connue. Écarté, `node-forge` 1.4.5 : sans dépendance, mais avec sa propre cryptographie en JavaScript. `reflect-metadata` 0.2.2 l’accompagne, car la bibliothèque l’exige. Dix-sept paquets environ entrent dans l’image, chargés seulement avec ce réglage.
- **Un certificat simple, pas une autorité locale** : l’avertissement est le même, et rien sur le PC ne peut signer d’autres sites.
- **Refusé avec `MONAPP_ROLLING`** : la passation entre deux processus travaille sous le HTTPS. Le proxy le termine alors.
- **Le volume et le réseau de l’ancien Caddy ne sont jamais supprimés.**
