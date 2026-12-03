# Vérification de la spécification

- [x] La voie VSDX existante et le manque sur le PNG embarqué sont distingués.
- [x] La source du média, les formats pris en charge et les limites sont explicites.
- [x] La scène de référence, la géométrie, la persistance et les critères de rejet sont observables.
- [x] Les droits de tableau et les garanties d’écriture s’appuient sur le parcours existant.
- [x] Le périmètre synthétique est distingué d’un export Lucidchart authentique.

## Preuves attendues après implémentation

- [ ] L’image statique figure dans l’aperçu et dans le tableau rechargé avec le cadre, la boîte et le rang attendus.
- [ ] La visibilité et le placement de la page sont évalués avant lecture du média. L’animation et le rapport incompatible sont signalés comme omis.
- [ ] Une relation homonyme, une cible absente et un PNG incohérent ou indécodable bloquent la création avant l’envoi. Les protections existantes de l’archive restent observées.
- [ ] Les budgets bornent le décodage par bitmap et par cible distincte, puis les octets par occurrence avant l’aperçu individuel ou du lot.
- [ ] Une ligne invalide bloque le lot en laissant ses aperçus valides disponibles. Après retrait, la création, la reprise et la lecture préservent l’image attendue.
- [ ] Les résultats sont conservés pour Chromium, Firefox et WebKit avec la régression PowerPoint et la revue indépendante.

## Extension progressive

- [x] Le filtre distingue SOF2 Huffman 8 bits, les variantes omises et le baseline originel.
- [x] La recette distingue structure progressive valide, erreur tardive, troncature, limites et rendu natif.
- [x] Les critères conservent l’orientation, les compteurs avant décodage et la politique d’écriture, avec mesure du coût natif avant intégration.
