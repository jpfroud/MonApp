# Lot 76 · Canevif sert le HTTPS lui-même

**But.** Retirer Caddy de l’installation Windows avant la huitième préversion : une faille connue de son image, joignable sans compte, occupait un cœur plus de dix secondes. Demande de la session de pilotage, le 24 décembre 2026. Tâche T91.

## Attendu

1. Éteint par défaut. Rien ne change pour OpenShift, Kubernetes ni derrière un proxy.
2. Certificat fabriqué au premier démarrage, gardé dans le volume, repris au redémarrage, renouvelé avant sa fin. Clé lisible du seul compte de Canevif, jamais dans un journal. Un certificat fourni est accepté.
3. TLS 1.2 au moins ; WebSocket, contrôle de santé, limites et délais gardés.
4. `canevif.ps1` : même commande, même adresse, rien à télécharger. Il reprend l’installation du propriétaire avec Caddy, et `-Retour` y ramène.
5. Relecture de sécurité indépendante, corrections relues.
